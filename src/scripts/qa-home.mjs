#!/usr/bin/env node
/**
 * 生产首页浏览器冒烟检查（无第三方依赖，需本机有 Chrome / Edge / Chromium）。
 *
 *   node src/scripts/qa-home.mjs
 *   CHROME_BIN=/path/to/chrome node src/scripts/qa-home.mjs
 *
 * 检查：桌面总览 / 国家切换 / 播放本期 / 移动端 1K 档 / 无 JS 降级 /
 *       同源请求与失败请求 / 控制台错误。退出码非 0 表示有检查失败。
 */

import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DATA_DIR = path.join(ROOT, 'data');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...args) => console.log(...args);

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('找不到 Chrome/Edge/Chromium；请设置 CHROME_BIN');
}

async function startServer() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.resolve(DATA_DIR, rel);
      if (!file.startsWith(path.resolve(DATA_DIR) + path.sep) && file !== path.resolve(DATA_DIR)) {
        res.writeHead(403);
        res.end('forbidden');
        return;
      }
      const info = await stat(file);
      if (!info.isFile()) throw new Error('not file');
      const body = await readFile(file);
      res.writeHead(200, {
        'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'content-length': body.length,
      });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: server.address().port };
}

async function launchChrome(profileDir) {
  const chrome = findChrome();
  const child = spawn(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--enable-unsafe-swiftshader',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const portFile = path.join(profileDir, 'DevToolsActivePort');
  for (let i = 0; i < 100; i += 1) {
    if (existsSync(portFile)) {
      const [port] = (await readFile(portFile, 'utf8')).split('\n');
      if (port) return { child, port: Number(port) };
    }
    if (child.exitCode !== null) throw new Error(`Chrome 启动失败（exit ${child.exitCode}）`);
    await sleep(100);
  }
  child.kill('SIGKILL');
  throw new Error('等待 Chrome DevTools 端口超时');
}

async function connectTarget(port) {
  for (let i = 0; i < 50; i += 1) {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = targets.find((t) => t.type === 'page');
    if (page) return page.webSocketDebuggerUrl;
    await sleep(100);
  }
  throw new Error('找不到浏览器页面目标');
}

function createCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let seq = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    } else {
      events.push(msg);
    }
  };
  const ready = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP WebSocket 连接失败'));
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result.value;
  };
  return { ws, send, evaluate, events, ready };
}

async function main() {
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push({ name, ok: Boolean(ok), detail });
    log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  };
  const feeds = JSON.parse(await readFile(path.join(ROOT, 'src/config/feeds.json'), 'utf8'));
  const expectedCountries = (feeds.countries || []).filter((entry) => entry.enabled !== false).length;

  const { server, port: httpPort } = await startServer();
  const profileDir = await mkdtemp(path.join(os.tmpdir(), 'whs-qa-'));
  let chrome = null;
  let cdp = null;
  try {
    chrome = await launchChrome(profileDir);
    const wsUrl = await connectTarget(chrome.port);
    cdp = createCdp(wsUrl);
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');

    const origin = `http://127.0.0.1:${httpPort}`;
    const errors = () =>
      cdp.events
        .filter((e) => /Runtime\.exceptionThrown|Log\.entryAdded|Runtime\.consoleAPICalled/.test(e.method))
        .map((e) => {
          if (e.method === 'Log.entryAdded') return e.params.entry.level === 'error' ? e.params.entry.text : null;
          if (e.method === 'Runtime.exceptionThrown') return e.params.exceptionDetails.text;
          return e.params.type === 'error' ? e.params.args.map((a) => a.value || a.description || '').join(' ') : null;
        })
        .filter(Boolean);
    const requests = () =>
      cdp.events
        .filter((e) => e.method === 'Network.responseReceived')
        .map((e) => ({ url: e.params.response.url, status: e.params.response.status }));
    const waitReady = async (timeout = 15000) => {
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        const state = await cdp.evaluate(`document.body ? ({ ready: document.body.classList.contains('is-ready'), noWebgl: document.body.classList.contains('is-no-webgl') }) : ({ ready: false, noWebgl: false })`);
        if (state.ready) return state;
        await sleep(150);
      }
      throw new Error('页面未在超时内进入 is-ready');
    };
    const navigate = async (url, waitMs = 0) => {
      cdp.events.length = 0;
      await cdp.send('Page.navigate', { url });
      if (waitMs) await sleep(waitMs);
    };
    const metrics = () =>
      cdp.evaluate(`(() => {
        const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), display: s.display }; };
        return {
          title: document.title,
          bodyClass: document.body.className,
          htmlClass: document.documentElement.className,
          overviewVisible: getComputedStyle(document.querySelector('.overview-panel')).display !== 'none',
          countriesVisible: [...document.querySelectorAll('.country')].filter((el) => getComputedStyle(el).display !== 'none').length,
          overviewCountries: document.querySelectorAll('.overview-country').length,
          overflowX: document.documentElement.scrollWidth - innerWidth,
          canvas: !!document.querySelector('#universe canvas'),
          storyPosition: getComputedStyle(document.querySelector('.story-panel')).position,
          hash: location.hash,
        };
      })()`);

    // ---------------------------------------------------------------- 桌面
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await navigate(`${origin}/index.html`);
    const desktopState = await waitReady();
    const desktopMetrics = await metrics();
    const desktopRequests = requests();
    const desktopErrors = errors();
    const badResponses = desktopRequests.filter((r) => r.status >= 400);
    const external = desktopRequests.filter((r) => !r.url.startsWith(origin) && !r.url.startsWith('data:'));
    const desktopResources = await cdp.evaluate(`performance.getEntriesByType('resource').map((r) => r.name)`);
    check('桌面：默认进入世界总览', desktopMetrics.bodyClass.includes('is-world-view') && desktopMetrics.overviewVisible && !desktopState.noWebgl, desktopMetrics.title);
    check('桌面：WebGL 地球启动且无横向溢出', desktopMetrics.canvas && desktopMetrics.overflowX <= 0, `overflowX=${desktopMetrics.overflowX}`);
    check('桌面：首屏加载 2K 档且不加载 8K', desktopResources.some((u) => /earth-day-2k\.jpg/.test(u)) && !desktopResources.some((u) => /earth-day-8k/.test(u)));
    check('请求：全部同源且无 4xx/5xx', external.length === 0 && badResponses.length === 0, `requests=${desktopRequests.length}`);
    check('控制台：无错误', desktopErrors.length === 0, desktopErrors.join(' | '));

    const country = await cdp.evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('.overview-country[data-code="JP"]').click();
      await sleep(900);
      const result = { hash: location.hash, code: document.querySelector('.country.is-current')?.dataset.code, headlines: document.querySelectorAll('.country.is-current .headline').length };
      document.querySelector('.country.is-current .headline-link').click();
      await sleep(750);
      const dialog = document.querySelector('#story-dialog');
      const isDialogOpen = () => document.body.classList.contains('is-summary-open') && dialog.getAttribute('aria-hidden') === 'false';
      result.dialog = {
        open: isDialogOpen(),
        title: dialog.querySelector('#story-dialog-title').textContent.trim(),
        archive: dialog.querySelector('#story-dialog-archive').getAttribute('href'),
        sourceVisible: !dialog.querySelector('#story-dialog-source').hidden,
        hasSummaryOrEmpty: !dialog.querySelector('#story-dialog-summary').hidden || !dialog.querySelector('#story-dialog-empty').hidden,
        hashAfterOpen: location.hash,
      };
      dialog.querySelector('#story-dialog-dismiss').click();
      await sleep(100);
      result.dialogClosed = !isDialogOpen();
      document.querySelector('#brand').click();
      await sleep(700);
      return { ...result, backToWorld: document.body.classList.contains('is-world-view') && location.hash === '' };
    })()`);
    check('交互：进入日本并返回世界总览', country.code === 'JP' && country.hash === '#JP' && country.headlines > 0 && country.backToWorld, JSON.stringify({ code: country.code, hash: country.hash, headlines: country.headlines }));
    check('交互：点击标题就地弹出摘要层', country.dialog.open && country.dialog.title.length > 0 && country.dialog.archive.startsWith('event.html?e=') && country.dialog.hashAfterOpen === '#JP' && country.dialog.hasSummaryOrEmpty && country.dialogClosed, JSON.stringify(country.dialog));

    const playback = await cdp.evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const trigger = document.querySelector('.ticket') || document.querySelector('#play-snapshot');
      if (!trigger) return { open: false, kicker: '', chapters: 0, closed: false, error: 'no playback trigger' };
      trigger.click();
      await sleep(500);
      const chapters = document.querySelectorAll('.playback-chapter').length;
      const open = !document.querySelector('#playback').hidden && chapters > 0;
      const next = document.querySelector('#playback-next');
      if (next) { next.click(); await sleep(300); }
      const kicker = document.querySelector('#playback-kicker').textContent;
      document.querySelector('#playback-close').click();
      await sleep(250);
      return { open, kicker, chapters, closed: document.querySelector('#playback').hidden };
    })()`);
    check('交互：票根播放 / 下一章 / 退出', playback.open && playback.chapters > 0 && (playback.chapters < 2 || /02 \//.test(playback.kicker)) && playback.closed, JSON.stringify(playback));

    // ---------------------------------------------------------------- 移动端
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await navigate(`${origin}/index.html`);
    await waitReady();
    const mobileMetrics = await metrics();
    const mobileResources = await cdp.evaluate(`performance.getEntriesByType('resource').map((r) => r.name)`);
    const mobileTextures = mobileResources.filter((u) => /textures\//.test(u));
    check('移动端：1K 纹理档且不加载 2K/4K', mobileTextures.length > 0 && mobileTextures.every((u) => /-1k\.jpg/.test(u)), mobileTextures.map((u) => u.split('/').pop()).join(','));
    check(`移动端：无横向溢出且 ${expectedCountries} 国索引可用`, mobileMetrics.overflowX <= 0 && mobileMetrics.overviewVisible && mobileMetrics.overviewCountries === expectedCountries, `overflowX=${mobileMetrics.overflowX}, countries=${mobileMetrics.overviewCountries}`);
    const mobileDialog = await cdp.evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('.overview-country[data-code="DE"]').click();
      await sleep(900);
      document.querySelector('.country.is-current .headline-link').click();
      await sleep(750);
      const dialog = document.querySelector('#story-dialog');
      const rect = dialog.getBoundingClientRect();
      const isDialogOpen = () => document.body.classList.contains('is-summary-open') && dialog.getAttribute('aria-hidden') === 'false';
      const result = { open: isDialogOpen(), fits: rect.left >= 0 && rect.right <= innerWidth + 1 && rect.top >= 0 && rect.bottom <= innerHeight + 1, rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, iw: innerWidth, ih: innerHeight } };
      dialog.querySelector('#story-dialog-close').click();
      await sleep(100);
      result.closed = !isDialogOpen();
      document.querySelector('#brand').click();
      await sleep(500);
      return result;
    })()`);
    check('移动端：摘要弹层完整落在视口内', mobileDialog.open && mobileDialog.fits && mobileDialog.closed, JSON.stringify(mobileDialog));

    // ---------------------------------------------------------------- 无 JS
    await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
    await navigate(`${origin}/index.html`);
    await sleep(500);
    const nojs = await metrics();
    const nojsErrors = errors();
    check(`无 JS：${expectedCountries} 国回到文档流且仍可读`, nojs.htmlClass === '' && nojs.countriesVisible === expectedCountries && nojs.storyPosition === 'relative', `countries=${nojs.countriesVisible}`);
    check('无 JS：无脚本错误', nojsErrors.length === 0, nojsErrors.join(' | '));

    // ---------------------------------------------------------------- 事件档案
    await cdp.send('Emulation.setScriptExecutionDisabled', { value: false });
    await navigate(`${origin}/event.html`);
    await sleep(500);
    const eventIndex = await cdp.evaluate(`({
      title: document.title,
      rows: document.querySelectorAll('.index a').length,
      back: !!document.querySelector('.bar a[href="index.html"]'),
      bg: getComputedStyle(document.documentElement).backgroundColor,
    })`);
    check('事件档案：索引渲染、深色视觉与返回首页', eventIndex.title.includes('事件档案') && eventIndex.rows > 0 && eventIndex.back && (eventIndex.bg === 'rgb(2, 8, 17)' || eventIndex.bg === 'rgb(5, 8, 15)'), JSON.stringify(eventIndex));
    await cdp.evaluate(`document.querySelector('.index a').click(); true`);
    await sleep(600);
    const eventDetail = await cdp.evaluate(`({
      entries: document.querySelectorAll('.entry').length,
      hasSearch: !!document.querySelector('#entry-filter'),
      hasFacts: document.querySelectorAll('.fact').length === 3,
    })`);
    check('事件档案：条目、筛选与统计正常', eventDetail.entries > 0 && eventDetail.hasSearch && eventDetail.hasFacts, JSON.stringify(eventDetail));
    const eventErrors = errors();
    check('事件档案：无控制台错误', eventErrors.length === 0, eventErrors.join(' | '));
  } finally {
    try { cdp?.ws?.close(); } catch { /* ignore */ }
    try { chrome?.child?.kill('SIGTERM'); } catch { /* ignore */ }
    await new Promise((resolve) => server.close(resolve));
    await sleep(150);
    await rm(profileDir, { recursive: true, force: true });
  }

  const failed = results.filter((r) => !r.ok);
  log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length > 0) process.exit(1);
}

main().catch((error) => {
  console.error(`QA 运行失败：${error.stack || error.message}`);
  process.exit(1);
});
