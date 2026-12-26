import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const CHROME_PATH =
  process.env.CHROME_PATH ||
  'C:\\Users\\蒋宇翔\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CDPSession {
  constructor(wsUrl, label = 'tab') {
    this.wsUrl = wsUrl;
    this.label = label;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
    this.failedRequests = [];
    this.badHttpResponses = [];
    this.requests = [];
    this.webSockets = [];
    this.externalRequests = [];
    this.blockedExternal = [];
    this.allowedOrigin = 'http://127.0.0.1';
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
          this.handleEvent(msg.method, msg.params);
        }
      });
    });
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Network.enable');
    await this.send('Log.enable');
  }

  on(method, cb) {
    const list = this.listeners.get(method) ?? [];
    list.push(cb);
    this.listeners.set(method, list);
  }

  handleEvent(method, params) {
    if (method === 'Runtime.exceptionThrown') {
      this.exceptions.push(
        params?.exceptionDetails?.exception?.description ||
          params?.exceptionDetails?.text ||
          JSON.stringify(params)
      );
    } else if (method === 'Runtime.consoleAPICalled') {
      if (params.type === 'error') {
        this.consoleErrors.push(
          (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ')
        );
      }
    } else if (method === 'Network.requestWillBeSent') {
      const url = params?.request?.url ?? '';
      this.requests.push({ url, method: params?.request?.method ?? 'GET', type: params?.type ?? '' });
      if (url.startsWith('http') && !url.startsWith(this.allowedOrigin)) {
        this.externalRequests.push(url);
      }
    } else if (method === 'Network.webSocketCreated') {
      const url = params?.url ?? '';
      this.webSockets.push(url);
      if (!url.startsWith(this.allowedOrigin.replace('http', 'ws'))) {
        this.externalRequests.push(url);
      }
    } else if (method === 'Network.loadingFailed') {
      if (!params?.canceled) {
        this.failedRequests.push(`${params?.errorText} (${params?.type}) ${params?.requestId}`);
      }
    } else if (method === 'Network.responseReceived') {
      const status = params?.response?.status ?? 200;
      const url = params?.response?.url ?? '';
      if (status >= 400 && !url.includes('favicon.ico')) {
        this.badHttpResponses.push(`${status} ${url}`);
      }
    }
    for (const cb of this.listeners.get(method) ?? []) cb(params);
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

  async setBlockedUrls(urls) {
    await this.send('Network.setBlockedURLs', { urls });
  }

  async setOffline(offline) {
    await this.send('Network.emulateNetworkConditions', {
      offline,
      latency: 0,
      downloadThroughput: offline ? 0 : -1,
      uploadThroughput: offline ? 0 : -1,
    });
  }

  async navigate(url, waitMs = 1000) {
    await this.send('Page.navigate', { url });
    await sleep(waitMs);
  }

  async reload(waitMs = 1200) {
    await this.send('Page.reload', { ignoreCache: false });
    await sleep(waitMs);
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval failed'
      );
    }
    return res.result?.value;
  }

  async waitFor(selector, timeoutMs = 12000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const found = await this.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
      if (found) return true;
      await sleep(150);
    }
    return false;
  }

  async waitForText(text, timeoutMs = 12000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const found = await this.evaluate(`document.body && document.body.innerText.includes(${JSON.stringify(text)})`);
      if (found) return true;
      await sleep(150);
    }
    return false;
  }

  async waitForFunction(expression, timeoutMs = 12000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await this.evaluate(expression)) return true;
      await sleep(150);
    }
    return false;
  }

  async click(selector) {
    const ok = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    await sleep(250);
    return ok;
  }

  async clickByText(text, options = {}) {
    const { selector = 'button', exact = false } = options;
    const ok = await this.evaluate(`(() => {
      const nodes = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
      const target = nodes.find((el) => {
        const value = (el.textContent || '').trim();
        return ${exact ? `value === ${JSON.stringify(text)}` : `value.includes(${JSON.stringify(text)})`};
      });
      if (!target) return false;
      target.click();
      return true;
    })()`);
    await sleep(300);
    return ok;
  }

  async clickAt(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
    await sleep(300);
  }

  /**
   * Real CDP mouse hit-test. Unlike element.click(), this lands at viewport
   * coordinates, so an overlay or misplaced control can actually intercept it.
   */
  async clickSelectorReal(selector, options = {}) {
    const { index = 0, scrollIntoView = true } = options;
    const rect = await this.evaluate(`(() => {
      const el = document.querySelectorAll(${JSON.stringify(selector)})[${index}];
      if (!el) return null;
      if (${scrollIntoView}) {
        el.scrollIntoView({ block: 'center', inline: 'center' });
      }
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height };
    })()`);
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    await sleep(160);
    await this.clickAt(rect.x, rect.y);
    return true;
  }

  async clickByTextReal(text, options = {}) {
    const { selector = 'button', exact = false, index = 0, scrollIntoView = true } = options;
    const rect = await this.evaluate(`(() => {
      const nodes = Array.from(document.querySelectorAll(${JSON.stringify(selector)})).filter((el) => {
        const value = (el.textContent || '').trim();
        return ${exact ? `value === ${JSON.stringify(text)}` : `value.includes(${JSON.stringify(text)})`};
      });
      const el = nodes[${index}];
      if (!el) return null;
      if (${scrollIntoView}) el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height, text: (el.textContent || '').trim() };
    })()`);
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    await sleep(180);
    await this.clickAt(rect.x, rect.y);
    return true;
  }

  async setInputValue(selector, value) {
    const ok = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await sleep(150);
    return ok;
  }

  async pressKey(key) {
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key });
    await sleep(200);
  }

  async screenshot(filePath) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
    return filePath;
  }

  async close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

export async function waitForCdp(port, timeoutMs = 20000) {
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

export async function launchChrome({
  port = 9333,
  userDataDir,
  chromePath = CHROME_PATH,
  extraArgs = [],
}) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const child = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--no-proxy-server',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--disable-features=OptimizationHints,MediaRouter,Translate',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      ...extraArgs,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  await waitForCdp(port);
  return {
    port,
    child,
    async kill() {
      try {
        child.kill();
      } catch {
        // ignore
      }
      await sleep(500);
    },
  };
}

export async function openTab(port, url = 'about:blank', label = 'tab') {
  const r = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, {
    method: 'PUT',
  });
  if (!r.ok) throw new Error(`Could not open tab: HTTP ${r.status}`);
  const info = await r.json();
  const sess = new CDPSession(info.webSocketDebuggerUrl, label);
  await sess.connect();
  return { id: info.id, sess };
}

export async function closeTab(port, id, sess) {
  await sess.close();
  try {
    await fetch(`http://127.0.0.1:${port}/json/close/${id}`);
  } catch {
    // ignore
  }
}
